import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AssignDialog, CompleteDialog } from '../../components/admin/DeliveryDialogs';
import { Button } from '../../components/common/Button';
import { PagedList } from '../../components/common/PagedList';
import { EmptyState } from '../../components/common/EmptyState';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Tabs } from '../../components/common/Tabs';
import { SelectField } from '../../components/forms/SelectField';
import { LiveMap } from '../../components/map/LiveMap';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { useToast } from '../../components/notifications/Toasts';
import { usePollEvery } from '../../context/LiveContext';
import { usePages } from '../../hooks/usePages';
import { cancelOrder } from '../../services/finance.service';
import { confirmReturnByAdmin, getAdminDeliveries, getLiveRiders, getQrScans, verifyPharmacyVisit } from '../../services/rider.service';
import { beforeCollection, carrying } from '../../types/orderStatus';
import type { AdminDelivery, LiveRider, WaitingOrder } from '../../types/rider';
import { formatDateTime, formatDistance, formatPhone, formatTime } from '../../utils/format';

const tabs = { waiting: 'Waiting for a rider', active: 'With a rider', scans: 'Scanned codes' };
type Tab = keyof typeof tabs;
type Action = 'assign' | 'verify' | 'complete' | 'return' | 'cancel';
interface Open {
  action: Action;
  order: { requestId: string; requestNumber: string };
}
type Ask = (action: Action, order: Open['order']) => void;
const box = 'flex flex-col gap-2 panel p-4';

function Waiting({ orders, ask }: { orders: WaitingOrder[]; ask: Ask }) {
  if (!orders.length) return <p className="text-muted">Every paid order has a rider.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {orders.map((order) => (
        <li key={order.requestId} className={box}>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{order.requestNumber}</span>
            <StatusBadge tone={order.needsAttention ? 'bad' : 'wait'}>{order.needsAttention ? 'Nobody nearby accepted' : 'Asking riders'}</StatusBadge>
          </span>
          <span>
            {order.pharmacyName}, {order.area}
          </span>
          <span className="text-sm text-muted">
            Waiting since {formatDateTime(order.paidAt)}. {order.openOffers} {order.openOffers === 1 ? 'rider is' : 'riders are'} being asked now.
          </span>
          <div className="flex flex-wrap gap-3">
            <Button look="secondary" aria-label={`Choose a rider for ${order.requestNumber}`} onClick={() => ask('assign', order)}>
              Choose a rider
            </Button>
            <Button look="danger" aria-label={`Cancel and refund, ${order.requestNumber}`} onClick={() => ask('cancel', order)}>
              Cancel and refund
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Steps for when a camera, a GPS or a phone does not work. */
function actionsFor(delivery: AdminDelivery): [Action, string][] {
  const { orderStatus, isHandedOver } = delivery;
  if (orderStatus === 'delivery_failed') return [['return', 'The pharmacy has it back']];
  if (carrying.includes(orderStatus)) return [['complete', 'Finish without the code']];
  if (!beforeCollection.includes(orderStatus)) return [];
  return [
    ...(orderStatus === 'rider_to_pharmacy' || orderStatus === 'rider_at_pharmacy' ? ([['verify', 'Confirm the pharmacy']] as [Action, string][]) : []),
    ...(isHandedOver ? [] : ([['assign', 'Change the rider'], ['cancel', 'Cancel and refund']] as [Action, string][])),
  ];
}

function whereIs(live: LiveRider | undefined): string {
  if (!live?.position) return 'No position yet';
  return live.position.isStale ? `Last seen at ${formatTime(live.position.recordedAt)}` : `Position from ${formatTime(live.position.recordedAt)}`;
}

function Active({ deliveries, ask }: { deliveries: AdminDelivery[]; ask: Ask }) {
  const live = useQuery({ queryKey: ['admin', 'live-riders'], queryFn: ({ signal }) => getLiveRiders(signal), refetchInterval: usePollEvery(10_000, 30_000), enabled: deliveries.length > 0 });
  if (!deliveries.length) return <EmptyState icon="delivery">No rider has an order at the moment.</EmptyState>;
  const pins = (live.data ?? []).flatMap(({ requestId, requestNumber, riderName, position }) =>
    position && !position.isStale ? [{ id: requestId, title: `${riderName}, ${requestNumber}`, letter: riderName.charAt(0), latitude: position.latitude, longitude: position.longitude }] : [],
  );
  return (
    <>
      <LiveMap pins={pins} label="Map with riders who have an order" />
      <ul className="flex flex-col gap-3">
        {deliveries.map((delivery) => (
          <li key={delivery.id} className={box}>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{delivery.requestNumber}</span>
              <StatusBadge tone={delivery.orderStatus === 'delivery_failed' ? 'bad' : 'wait'}>{delivery.orderStatusLabel}</StatusBadge>
            </span>
            <span>
              {delivery.pharmacyName} ({formatPhone(delivery.pharmacyPhone)}) to {delivery.dropArea}
            </span>
            <span>
              Rider:{' '}
              <Link to={`/admin/riders/${delivery.riderId}`} className="text-link">
                {delivery.riderName}
              </Link>
              {delivery.riderPhone ? `, ${formatPhone(delivery.riderPhone)}` : ''}
            </span>
            <span className="text-sm text-muted">
              Since {formatDateTime(delivery.createdAt)}. {whereIs(live.data?.find(({ requestId }) => requestId === delivery.requestId))}.
            </span>
            <div className="flex flex-wrap gap-3">
              {actionsFor(delivery).map(([action, label]) => (
                <Button key={action} look={action === 'cancel' ? 'danger' : 'secondary'} aria-label={`${label}, ${delivery.requestNumber}`} onClick={() => ask(action, delivery)}>
                  {label}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const scanWords: Record<string, string> = {
  success: 'Right code',
  invalid: 'Not a PharmaChoice code',
  revoked: 'Replaced code',
  expired: 'Expired code',
  pharmacy_inactive: 'Pharmacy not active',
  not_assigned: "Not this rider's order",
  wrong_pharmacy: 'Wrong pharmacy',
  not_paid: 'Order not paid',
  wrong_status: 'Not at the pharmacy yet',
  too_far: 'Too far from the pharmacy',
};

/** Every scan is recorded, also the refused ones, so misuse can be seen. */
function Scans() {
  const [result, setResult] = useState('');
  const scans = usePages(['admin', 'qr-scans'], getQrScans, { result });
  return (
    <>
      <div className="max-w-xs">
        <SelectField label="Show" value={result} onChange={(event) => setResult(event.target.value)}>
          <option value="">All</option>
          {Object.entries(scanWords).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <PagedList query={scans} label="Loading the scans" empty="No scans.">
        {(scan) => (
          <>
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{scan.riderName}</span>
              <StatusBadge tone={scan.result === 'success' ? 'good' : 'bad'}>{scanWords[scan.result] ?? scan.result}</StatusBadge>
            </span>
            <span>{[scan.requestNumber && `Order ${scan.requestNumber}`, scan.pharmacyName && `code of ${scan.pharmacyName}`].filter(Boolean).join(', ') || 'Unknown code'}</span>
            <span className="text-sm text-muted">
              {formatDateTime(scan.at)}
              {scan.distanceMeters === undefined ? '' : `, ${formatDistance(scan.distanceMeters)} from the pharmacy`}
            </span>
          </>
        )}
      </PagedList>
    </>
  );
}

const reasonDialogs = {
  verify: {
    title: 'Confirm that the rider is at the pharmacy?',
    message: "This replaces the scan of the code. Call the pharmacy first. It must still confirm the handover.",
    confirmLabel: 'Confirm',
    run: verifyPharmacyVisit,
  },
  return: {
    title: 'Is the package back at the pharmacy?',
    message: 'Call the pharmacy first. The customer can then get a refund, and the rider is paid for the trip.',
    confirmLabel: 'Confirm the return',
    run: confirmReturnByAdmin,
  },
  cancel: { title: 'Cancel this paid order?', message: 'The customer gets all of the money back. This cannot be undone.', confirmLabel: 'Cancel and refund', run: cancelOrder },
};

export function DeliveriesPage() {
  const asked = useSearchParams()[0].get('tab') ?? '';
  const tab = asked in tabs ? (asked as Tab) : 'waiting';
  const [open, setOpen] = useState<Open>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const deliveries = useQuery({ queryKey: ['admin', 'deliveries'], queryFn: ({ signal }) => getAdminDeliveries(signal), refetchInterval: usePollEvery(10_000) });
  const ask: Ask = (action, order) => setOpen({ action, order });
  const saved = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
    toast('Saved');
  };
  const close = () => setOpen(undefined);
  const dialog = open && open.action in reasonDialogs ? reasonDialogs[open.action as keyof typeof reasonDialogs] : undefined;
  return (
    <>
      <h1 className="page-title">Deliveries</h1>
      <Tabs label="Kinds of deliveries" tabs={tabs} current={tab} />
      {tab === 'scans' ? (
        <Scans />
      ) : (
        <QueryState query={deliveries} label="Loading deliveries">
          {({ waiting, active }) => (tab === 'waiting' ? <Waiting orders={waiting} ask={ask} /> : <Active deliveries={active} ask={ask} />)}
        </QueryState>
      )}
      {open?.action === 'assign' ? <AssignDialog order={open.order} onSaved={saved} onClose={close} /> : null}
      {open?.action === 'complete' ? <CompleteDialog order={open.order} onSaved={saved} onClose={close} /> : null}
      {open && dialog ? (
        <ReasonDialog
          title={dialog.title}
          message={`${open.order.requestNumber}. ${dialog.message}`}
          label="Reason"
          confirmLabel={dialog.confirmLabel}
          onConfirm={async (reason) => {
            await dialog.run(open.order.requestId, reason);
            saved();
          }}
          onClose={close}
        />
      ) : null}
    </>
  );
}
