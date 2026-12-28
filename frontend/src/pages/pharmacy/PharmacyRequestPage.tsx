import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChatButton } from '../../components/chat/ChatButton';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { ErrorState } from '../../components/common/ErrorState';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { StatusBadge } from '../../components/common/StatusBadge';
import { TimeLeft } from '../../components/common/TimeLeft';
import { RuleBadge } from '../../components/customer/medicineParts';
import { OrderHelp } from '../../components/support/OrderHelp';
import { FileViewer } from '../../components/modals/FileViewer';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { OrderPreparation } from '../../components/pharmacy/OrderPreparation';
import { PrescriptionChecks } from '../../components/pharmacy/PrescriptionChecks';
import { QuotationSection } from '../../components/pharmacy/QuotationSection';
import { RiderAtCounter } from '../../components/pharmacy/RiderAtCounter';
import { usePollEvery } from '../../context/LiveContext';
import { toApiError } from '../../services/apiClient';
import { acceptRequest, declineRequest, getInboxRequest, releaseReservation } from '../../services/pharmacy.service';
import { withRider } from '../../types/orderStatus';
import type { InboxDetails, InboxItem } from '../../types/pharmacy';
import { asSentence, formatDistance } from '../../utils/format';

/** What the pharmacy knows from its own list. It is a hint, not a promise to the customer. */
function StockHint({ item }: { item: InboxItem }) {
  if (!item.listing) return <span className="text-sm text-muted">Not in your stock list</span>;
  const { stock } = item.listing;
  return <span className={`text-sm ${stock < item.quantity ? 'text-bad-ink' : 'text-good-ink'}`}>{stock ? `${stock} in your stock` : 'Out of stock'}</span>;
}

function Medicines({ items }: { items: InboxItem[] }) {
  const [viewing, setViewing] = useState<string>();
  return (
    <Card title="Medicines">
      <ul className="flex flex-col divide-y divide-line">
        {items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3 py-3">
            <div className="flex min-w-0 flex-col items-start gap-1">
              <span className="font-semibold">
                {item.medicineName} {item.strength}
              </span>
              <span className="text-sm text-muted">{item.genericName ? `${item.genericName}, ${item.manufacturer}` : 'Typed by the customer'}</span>
              <RuleBadge rule={item.prescriptionRule} />
              <StockHint item={item} />
              <span className="text-sm text-muted">{item.allowSubstitute ? 'A substitute may be offered' : 'No substitute wanted'}</span>
              {item.notes ? <span>Customer's note: {item.notes}</span> : null}
              {item.referenceFileId ? (
                <Button look="secondary" onClick={() => setViewing(item.referenceFileId)}>
                  See the photo
                </Button>
              ) : null}
            </div>
            <span className="text-right font-semibold">
              {item.quantity} × {item.unit}
            </span>
          </li>
        ))}
      </ul>
      {viewing ? <FileViewer fileId={viewing} title="Photo from the customer" onClose={() => setViewing(undefined)} /> : null}
    </Card>
  );
}

const limitWords: Record<string, string> = {
  quotation_pending_approval: 'The customer answers',
  payment_pending: 'The customer pays',
};

function Details({ request, refresh }: { request: InboxDetails; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState<'decline' | 'release'>();
  const accept = useMutation({ mutationFn: () => acceptRequest(request.id), onSettled: refresh });
  const { reservation } = request;
  const isHeld = reservation?.status === 'active';
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title whitespace-nowrap">{request.requestNumber}</h1>
        <StatusBadge tone={request.tab === 'closed' ? 'bad' : request.order ? 'good' : 'wait'}>{request.statusLabel}</StatusBadge>
      </div>
      <p className="text-muted">
        {formatDistance(request.distanceMeters)} away, {request.area}
      </p>
      {isHeld && reservation.expiresAt ? (
        <TimeLeft until={reservation.expiresAt} label={limitWords[request.status ?? ''] ?? 'Send your quotation'} onEnd={() => void refresh()} />
      ) : null}
      {reservation?.closeReason ? <Notice tone="wait">{reservation.closeReason}</Notice> : null}
      {request.closedReason && !reservation ? <Notice tone="wait">{asSentence(request.closedReason)} This request is no longer available to you.</Notice> : null}
      {request.status === 'payment_pending' ? (
        <Notice tone="good">The customer accepted your quotation. Do not pack or hand over anything until it is paid.</Notice>
      ) : null}

      {request.order && withRider.includes(request.status ?? '') ? (
        <RiderAtCounter requestId={request.id} status={request.status ?? ''} isPacked={request.order.preparationStatus === 'ready'} refresh={refresh} />
      ) : null}
      {request.order ? <OrderPreparation request={request} order={request.order} refresh={refresh} /> : null}
      <Medicines items={request.items} />
      {request.customerName ? (
        <Card title="Customer">
          <p className="font-semibold">{request.customerName}</p>
          {request.instructions ? <p>Instructions: {request.instructions}</p> : null}
          <ChatButton requestId={request.id} channel="customer_pharmacy" />
        </Card>
      ) : null}

      {request.tab === 'new' ? (
        <Card title="Can you supply this?">
          <p>
            If you accept, no other pharmacy can take it. You then see the customer's name{request.hasPrescription ? ' and prescription' : ''}, and have limited time to
            send a quotation.
          </p>
          {accept.isError ? <ErrorState error={toApiError(accept.error)} /> : null}
          <div className="flex flex-wrap gap-3">
            <Button disabled={accept.isPending} onClick={() => accept.mutate()}>
              Accept and check it
            </Button>
            <Button look="secondary" onClick={() => setOpen('decline')}>
              Decline
            </Button>
          </div>
        </Card>
      ) : null}
      {reservation && request.prescriptions?.length ? (
        <PrescriptionChecks prescriptions={request.prescriptions} reservation={reservation} onChanged={() => void refresh()} />
      ) : null}
      {reservation ? <QuotationSection request={request} reservation={reservation} onChanged={() => void refresh()} /> : null}
      {isHeld ? (
        <Button look="danger" className="self-start" onClick={() => setOpen('release')}>
          I cannot supply this order
        </Button>
      ) : null}

      {open === 'decline' ? (
        <ReasonDialog
          title="Decline this request?"
          label="Reason for the customer"
          confirmLabel="Decline"
          onConfirm={async (reason) => {
            await declineRequest(request.id, reason);
            await refresh();
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
      {reservation ? <OrderHelp order={request} area="pharmacy" /> : null}
      {open === 'release' && reservation ? (
        <ReasonDialog
          title="Give this request back?"
          message="It then goes to another pharmacy, and you cannot take it back."
          label="Reason for the customer"
          confirmLabel="Give it back"
          onConfirm={async (reason) => {
            await releaseReservation(reservation.id, reason);
            await refresh();
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </>
  );
}

export function PharmacyRequestPage() {
  const { requestId = '' } = useParams();
  const queryClient = useQueryClient();
  const [soon, later] = [usePollEvery(8_000), usePollEvery(20_000)];
  const request = useQuery({
    queryKey: ['inbox-request', requestId],
    queryFn: ({ signal }) => getInboxRequest(requestId, signal),
    refetchInterval: ({ state }) => (withRider.includes(state.data?.status ?? '') ? soon : later),
  });
  const refresh = async () => {
    void queryClient.invalidateQueries({ queryKey: ['inbox'] });
    await request.refetch();
  };
  return (
    <>
      <Link to="/pharmacy/requests" className="flex min-h-11 items-center self-start text-link">
        All requests
      </Link>
      <QueryState query={request} label="Loading the request">
        {(details) => <Details request={details} refresh={refresh} />}
      </QueryState>
    </>
  );
}
