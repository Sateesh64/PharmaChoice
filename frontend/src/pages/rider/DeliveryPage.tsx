import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChatButton } from '../../components/chat/ChatButton';
import { Button, buttonLook } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { OrderHelp } from '../../components/support/OrderHelp';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { DeliverForm } from '../../components/rider/DeliverForm';
import { ScanDialog } from '../../components/rider/ScanDialog';
import { usePollEvery } from '../../context/LiveContext';
import { useRiderWork } from '../../context/RiderWorkContext';
import { toApiError } from '../../services/apiClient';
import { findPlace } from '../../services/position';
import * as rider from '../../services/rider.service';
import { isShowcase, rideTo } from '../../services/showcase';
import type { Delivery, NextStep, Point } from '../../types/rider';
import { asSentence, formatDateTime, formatDistance, formatMoney, formatPhone } from '../../utils/format';
import { directionsTo } from '../../utils/geo';

const linkLook = buttonLook('secondary');
const beforeCollection: NextStep[] = ['start', 'arrive', 'scan', 'wait_for_handover', 'collect'];

function Way({ to, phone, who }: { to: Point; phone?: string | undefined; who: string }) {
  return (
    <div className="flex flex-wrap gap-3">
      <a href={directionsTo(to)} target="_blank" rel="noreferrer" className={linkLook}>
        Open in Google Maps
      </a>
      {phone ? (
        <a href={`tel:${phone}`} className={linkLook}>
          Call {who}
        </a>
      ) : null}
    </div>
  );
}

interface StepProps {
  delivery: Delivery;
  save: (delivery: Delivery) => void;
  refresh: () => Promise<unknown>;
}

/** What to do now. Every button only asks the API, which checks the order, the place and the code again. */
function Now({ delivery, save, refresh }: StepProps) {
  const [open, setOpen] = useState<'scan' | 'fail'>();
  const step = useMutation({
    mutationFn: async (name: 'start' | 'arrive' | 'collect' | 'depart' | 'near') =>
      name === 'arrive' ? rider.arriveAtPharmacy(delivery.id, await findPlace()) : rider.deliveryStep(delivery.id, name),
    onSuccess: save,
    onError: () => void refresh(),
  });
  const press = (name: Parameters<typeof step.mutate>[0], label: string) => (
    <Button className="self-start" disabled={step.isPending} onClick={() => step.mutate(name)}>
      {step.isPending ? 'One moment' : label}
    </Button>
  );
  const { nextStep, pharmacy, dropoff } = delivery;
  const packed = delivery.isPacked ? 'The order is packed.' : 'The pharmacy is still packing the order.';
  const problem = step.isError ? <ErrorState error={toApiError(step.error)} /> : null;

  if (nextStep === 'start') {
    return (
      <Card title="Go to the pharmacy">
        <p>{packed} The customer and the pharmacy see that you are coming.</p>
        {problem}
        {press('start', 'Start riding')}
      </Card>
    );
  }
  if (nextStep === 'arrive') {
    return (
      <Card title="Go to the pharmacy">
        <p>{packed} Press the button when you are there.</p>
        <Way to={pharmacy} phone={pharmacy.phone} who="the pharmacy" />
        {problem}
        {press('arrive', 'I am at the pharmacy')}
      </Card>
    );
  }
  if (nextStep === 'scan') {
    return (
      <Card title="Scan the pharmacy's code">
        <p>Ask for the PharmaChoice code at the counter. It proves that you are at the right pharmacy.</p>
        <Button className="self-start" onClick={() => setOpen('scan')}>
          Scan the code
        </Button>
        {open === 'scan' ? <ScanDialog delivery={delivery} onDone={save} onClose={() => setOpen(undefined)} /> : null}
      </Card>
    );
  }
  if (nextStep === 'wait_for_handover') {
    return (
      <Card title="Take the package">
        <Notice tone="good">The code is right.</Notice>
        <p>
          {packed} Say the order number {delivery.requestNumber}. The pharmacist compares you with your photo and confirms the handover. This page goes on by itself.
        </p>
      </Card>
    );
  }
  if (nextStep === 'collect') {
    return (
      <Card title="Take the package">
        <p>The pharmacy confirmed the handover. Check that the order number on the package is {delivery.requestNumber}.</p>
        {problem}
        {press('collect', 'I have the package')}
      </Card>
    );
  }
  if (nextStep === 'depart') {
    return (
      <Card title="Go to the customer">
        <p>The customer can follow you on the way.</p>
        {problem}
        {press('depart', 'Start riding')}
      </Card>
    );
  }
  if (nextStep === 'deliver' && dropoff) {
    return (
      <>
        <Card title="Go to the customer">
          <Way to={dropoff} phone={dropoff.contactPhone} who={dropoff.contactName} />
          {delivery.orderStatus === 'rider_to_customer' ? (
            <>
              {problem}
              <Button look="secondary" className="self-start" disabled={step.isPending} onClick={() => step.mutate('near')}>
                Tell them I am nearly there
              </Button>
            </>
          ) : null}
        </Card>
        <Card title="Hand it over">
          <DeliverForm delivery={delivery} onDone={save} onRefused={() => void refresh()} />
          <Button look="danger" className="self-start" onClick={() => setOpen('fail')}>
            I cannot deliver it
          </Button>
        </Card>
        {open === 'fail' ? (
          <ReasonDialog
            title="You cannot deliver it?"
            message="Call the customer first. If it stays impossible, you bring the package back to the pharmacy. You are paid for the trip."
            label="What happened?"
            confirmLabel="Bring it back"
            onConfirm={async (reason) => save(await rider.failDelivery(delivery.id, reason))}
            onClose={() => setOpen(undefined)}
          />
        ) : null}
      </>
    );
  }
  if (nextStep === 'return') {
    return (
      <Card title="Bring it back to the pharmacy">
        <p>Give the package to the pharmacist, who confirms it. Then this delivery is finished.</p>
        <Way to={pharmacy} phone={pharmacy.phone} who="the pharmacy" />
      </Card>
    );
  }
  return null;
}

function Details({ delivery, save, refresh }: StepProps) {
  const [isLeaving, setIsLeaving] = useState(false);
  const { sharing } = useRiderWork();
  const { pharmacy, dropoff } = delivery;
  const next = delivery.nextStep === 'deliver' && dropoff ? dropoff : pharmacy;
  useEffect(() => {
    if (isShowcase && delivery.status === 'accepted') rideTo(next);
  }, [delivery.status, next]);
  const canLeave = delivery.nextStep && beforeCollection.includes(delivery.nextStep);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title whitespace-nowrap">{delivery.requestNumber}</h1>
        <StatusBadge tone={delivery.status === 'completed' ? 'good' : delivery.status === 'accepted' ? 'wait' : 'bad'}>
          {delivery.status === 'completed' ? 'Completed' : delivery.status === 'accepted' ? (delivery.orderStatusLabel ?? 'In progress') : 'Not yours any more'}
        </StatusBadge>
      </div>
      {delivery.status === 'completed' ? (
        <Notice tone="good">
          Finished{delivery.endedAt ? ` ${formatDateTime(delivery.endedAt)}` : ''}. You earned {formatMoney(delivery.earning)}.
        </Notice>
      ) : null}
      {delivery.reason ? <Notice tone="wait">{asSentence(delivery.reason)}</Notice> : null}
      {delivery.status === 'accepted' && sharing.problem ? <ErrorState error={sharing.problem} /> : null}
      <Now delivery={delivery} save={save} refresh={refresh} />
      <Card title="This delivery">
        <dl className="flex flex-col gap-3">
          <div>
            <dt className="text-sm text-muted">Pharmacy</dt>
            <dd className="font-semibold">{pharmacy.name}</dd>
            <dd>{pharmacy.address}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Customer, {formatDistance(delivery.tripMeters)} from the pharmacy</dt>
            {dropoff ? (
              <>
                <dd className="font-semibold">{dropoff.contactName}</dd>
                <dd>{dropoff.address}</dd>
                <dd>{formatPhone(dropoff.contactPhone)}</dd>
              </>
            ) : (
              <dd>
                {delivery.dropArea}
                {canLeave ? '. You see the address after you collect the package.' : ''}
              </dd>
            )}
          </div>
          <div>
            <dt className="text-sm text-muted">You earn</dt>
            <dd>{formatMoney(delivery.earning)}. The customer has paid, so take no money.</dd>
          </div>
        </dl>
      </Card>
      {delivery.requestId && delivery.status === 'accepted' ? <ChatButton requestId={delivery.requestId} channel="customer_rider" /> : null}
      {delivery.requestId ? <OrderHelp order={{ id: delivery.requestId, requestNumber: delivery.requestNumber }} area="rider" /> : null}
      {canLeave ? (
        <Button look="danger" className="self-start" onClick={() => setIsLeaving(true)}>
          Give up this delivery
        </Button>
      ) : null}
      {isLeaving ? (
        <ReasonDialog
          title="Give up this delivery?"
          message="Another rider gets it. You cannot take it back."
          label="Reason"
          confirmLabel="Give it up"
          onConfirm={async (reason) => {
            await rider.releaseDelivery(delivery.id, reason);
            await refresh();
          }}
          onClose={() => setIsLeaving(false)}
        />
      ) : null}
    </>
  );
}

export function DeliveryPage() {
  const { deliveryId = '' } = useParams();
  const queryClient = useQueryClient();
  const key = ['rider', 'delivery', deliveryId];
  const pollEvery = usePollEvery(5_000);
  const delivery = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => rider.getDelivery(deliveryId, signal),
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.status === 'accepted' ? pollEvery : false),
  });
  const refreshLists = () => {
    for (const name of ['dashboard', 'deliveries', 'earnings', 'settlements']) void queryClient.invalidateQueries({ queryKey: ['rider', name] });
  };
  const save = (changed: Delivery) => {
    queryClient.setQueryData(key, changed);
    refreshLists();
  };
  const refresh = async () => {
    refreshLists();
    await delivery.refetch();
  };
  return (
    <>
      <Link to="/rider/deliveries" className="flex min-h-11 items-center self-start text-link">
        All deliveries
      </Link>
      <QueryState query={delivery} label="Loading the delivery">
        {(details) => <Details delivery={details} save={save} refresh={refresh} />}
      </QueryState>
    </>
  );
}
