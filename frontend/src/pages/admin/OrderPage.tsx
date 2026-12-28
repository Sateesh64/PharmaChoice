import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackLink } from '../../components/common/BackLink';
import { Button } from '../../components/common/Button';
import { Card } from '../../components/common/Card';
import { Notice } from '../../components/common/Notice';
import { QueryState } from '../../components/common/QueryState';
import { QuotationTable } from '../../components/common/QuotationTable';
import { StatusBadge } from '../../components/common/StatusBadge';
import { toneOf } from '../../components/customer/RequestCard';
import { MoneyHead, PaymentFacts, RefundFacts } from '../../components/finance/parts';
import { SettlementFacts } from '../../components/finance/SettlementFacts';
import { paymentWords } from '../../components/finance/words';
import { ReasonDialog } from '../../components/modals/ReasonDialog';
import { useToast } from '../../components/notifications/Toasts';
import { ComplaintHead } from '../../components/support/ComplaintHead';
import { cancelOrder } from '../../services/finance.service';
import { getOrder, releaseReservation } from '../../services/management.service';
import type { OrderFile } from '../../types/admin';
import type { Quotation } from '../../types/customer';
import { asSentence, formatDateTime, formatDistance, formatMoney, formatPhone } from '../../utils/format';

const linkLook = 'text-link';
const askedWords: Record<string, string> = { open: 'Asked, no answer yet', reserved: 'Accepted', declined: 'Declined', closed: 'No longer asked' };
const holdWords: Record<string, { label: string; tone: 'good' | 'wait' | 'bad' }> = {
  active: { label: 'Working on it', tone: 'wait' },
  converted: { label: 'Got the order', tone: 'good' },
  released: { label: 'Given back', tone: 'bad' },
  expired: { label: 'Ran out of time', tone: 'bad' },
  quotation_rejected: { label: 'Quotation refused', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};
const quotationWords: Record<Quotation['status'], string> = {
  draft: 'Being written', submitted: 'Waiting for the customer', accepted: 'Accepted', rejected: 'Refused', expired: 'Ran out of time', superseded: 'Replaced', withdrawn: 'Withdrawn',
};
const tripWords: Record<string, string> = {
  offered: 'Asked', accepted: 'On the way', rejected: 'Refused', expired: 'Did not answer', withdrawn: 'Another rider was faster', released: 'Gave it back', completed: 'Done',
};
const actors: Record<string, string> = { customer: 'the customer', pharmacy: 'the pharmacy', rider: 'the rider', admin: 'an administrator', system: 'PharmaChoice', gateway: 'the payment service' };

function List<T>({ title, items, keyOf, children }: { title: string; items: T[]; keyOf: (item: T) => string; children: (item: T) => ReactNode }) {
  if (!items.length) return null;
  return (
    <Card title={title}>
      <ul className="flex flex-col divide-y divide-line">
        {items.map((item) => (
          <li key={keyOf(item)} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
            {children(item)}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const Row = ({ start, end }: { start: ReactNode; end: ReactNode }) => (
  <span className="flex flex-wrap items-center justify-between gap-2">
    <span className="font-semibold">{start}</span>
    {end}
  </span>
);

function Facts({ order }: { order: OrderFile }) {
  const { request, customer, prescriptionCount } = order;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Medicines">
        <ul className="flex flex-col divide-y divide-line">
          {request.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-2">
              <span>
                {item.medicineName} {item.strength}
              </span>
              <span className="text-muted">
                {item.quantity} × {item.unit}
              </span>
            </li>
          ))}
        </ul>
        {request.instructions ? <p className="text-muted">Instructions: {request.instructions}</p> : null}
        <p className="text-sm text-muted">
          {prescriptionCount
            ? `${prescriptionCount} ${prescriptionCount === 1 ? 'prescription' : 'prescriptions'}, which only the pharmacy can open.`
            : 'No prescription was added.'}
        </p>
      </Card>
      <Card title="People">
        <p>
          Customer:{' '}
          <Link to={`/admin/customers/${customer.id}`} className={linkLook}>
            {customer.name}
          </Link>
        </p>
        <p>
          Deliver to {request.delivery.contactName}, {formatPhone(request.delivery.contactPhone)}, {request.delivery.address}
        </p>
        <p>
          {request.selectionMode === 'nearby' ? 'The nearby pharmacies were asked.' : 'The customer chose the pharmacy.'}
          {request.pharmacy ? (
            <>
              {' '}
              Pharmacy:{' '}
              <Link to={`/admin/pharmacies/${request.pharmacy.id}`} className={linkLook}>
                {request.pharmacy.name}
              </Link>
            </>
          ) : null}
        </p>
      </Card>
    </div>
  );
}

function Details({ order }: { order: OrderFile }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <List title="Payments" items={order.payments} keyOf={({ id }) => id}>
        {(payment) => (
          <>
            <MoneyHead title="Payment" amount={payment.amount} badge={paymentWords[payment.status]} />
            <PaymentFacts payment={payment} />
          </>
        )}
      </List>
      <List title="Refunds" items={order.refunds} keyOf={({ id }) => id}>
        {(refund) => (
          <>
            <RefundFacts refund={refund} />
            {refund.status === 'requested' ? (
              <Link to="/admin/refunds?status=requested" className={linkLook}>
                Decide under Refunds
              </Link>
            ) : null}
          </>
        )}
      </List>
      <List title="Riders" items={order.assignments} keyOf={({ id }) => id}>
        {(trip) => (
          <>
            <Row
              start={
                <Link to={`/admin/riders/${trip.riderId}`} className={linkLook}>
                  {trip.riderName}
                </Link>
              }
              end={<span className="text-sm">{tripWords[trip.status] ?? trip.status}</span>}
            />
            <span className="text-sm text-muted">
              {formatDateTime(trip.createdAt)}, {formatDistance(trip.tripMeters)}, earns {formatMoney(trip.earning)}
            </span>
            {trip.reason ? <span className="text-sm">{asSentence(trip.reason)}</span> : null}
          </>
        )}
      </List>
      <List title="Payouts" items={order.settlements} keyOf={({ id }) => id}>
        {(settlement) => <SettlementFacts settlement={settlement} title={settlement.payeeName} />}
      </List>
      <List title="Complaints" items={order.complaints} keyOf={({ id }) => id}>
        {(complaint) => <ComplaintHead complaint={complaint} to={`/admin/complaints/${complaint.id}`} />}
      </List>
      <List title="Pharmacies that held it" items={order.reservations} keyOf={({ id }) => id}>
        {(hold) => (
          <>
            <Row
              start={
                <Link to={`/admin/pharmacies/${hold.pharmacyId}`} className={linkLook}>
                  {hold.attemptNumber}. {hold.pharmacyName}
                </Link>
              }
              end={<StatusBadge tone={holdWords[hold.status]?.tone ?? 'wait'}>{holdWords[hold.status]?.label ?? hold.status}</StatusBadge>}
            />
            <span className="text-sm text-muted">
              Accepted {formatDateTime(hold.createdAt)}
              {hold.closedAt ? `, ended ${formatDateTime(hold.closedAt)}` : hold.expiresAt ? `, has time until ${formatDateTime(hold.expiresAt)}` : ''}
            </span>
            {hold.closeReason ? <span className="text-sm">{asSentence(hold.closeReason)}</span> : null}
          </>
        )}
      </List>
      <List title="Pharmacies that were asked" items={order.asked} keyOf={({ pharmacyName, round }) => `${pharmacyName}${round}`}>
        {(asked) => (
          <>
            <Row start={asked.pharmacyName} end={<span className="text-sm">{asked.status === 'open' && asked.viewedAt ? 'Has opened it' : (askedWords[asked.status] ?? asked.status)}</span>} />
            <span className="text-sm text-muted">
              Round {asked.round}, {formatDistance(asked.distanceMeters)} away{asked.reason ? `. ${asSentence(asked.reason)}` : ''}
            </span>
          </>
        )}
      </List>
      <List title="Quotations" items={order.quotations} keyOf={({ id }) => id}>
        {(quotation) => (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">
              {quotation.pharmacyName}, version {quotation.version}: {formatMoney(quotation.grandTotal)}. {quotationWords[quotation.status]}
            </summary>
            <QuotationTable quotation={quotation} />
          </details>
        )}
      </List>
      <Card title="Everything that happened">
        <ol className="flex flex-col gap-3">
          {order.timeline.map((entry, index) => (
            <li key={index} className="flex flex-col gap-0.5">
              <Row start={entry.label} end={<span className="text-sm text-muted">{formatDateTime(entry.at)}</span>} />
              <span className="text-sm text-muted">
                By {entry.actorName ? `${entry.actorName} (${entry.actorRole})` : (actors[entry.actorRole] ?? entry.actorRole)}
                {entry.reason ? `. ${asSentence(entry.reason)}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

const dialogs = {
  release: {
    title: 'Take this request from the pharmacy?',
    message: 'A pharmacy near the customer can then accept it, or the customer chooses another one. Call the pharmacy first.',
    confirmLabel: 'Take it back',
    done: 'The pharmacy no longer holds this request',
    run: releaseReservation,
  },
  cancel: {
    title: 'Cancel this order?',
    message: 'If the customer has paid, they get all of the money back. This cannot be undone.',
    confirmLabel: 'Cancel the order',
    done: 'The order is cancelled',
    run: cancelOrder,
  },
};

export function OrderPage() {
  const { requestId = '' } = useParams();
  const [open, setOpen] = useState<keyof typeof dialogs>();
  const queryClient = useQueryClient();
  const toast = useToast();
  // Each reading is written to the log, so this page does not reload by itself.
  const order = useQuery({ queryKey: ['admin', 'order', requestId], queryFn: ({ signal }) => getOrder(requestId, signal), refetchOnWindowFocus: false });
  const dialog = open ? dialogs[open] : undefined;
  return (
    <>
      <BackLink to="/admin/orders">All orders</BackLink>
      <QueryState query={order} label="Loading the order">
        {(data) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="page-title whitespace-nowrap">{data.request.requestNumber}</h1>
              <StatusBadge tone={toneOf(data.request.status)}>{data.request.statusLabel}</StatusBadge>
              <Button look="secondary" disabled={order.isFetching} onClick={() => void order.refetch()}>
                Refresh
              </Button>
            </div>
            {data.needsAttention ? (
              <Notice tone="wait">
                {data.request.status === 'paid' ? 'Every rider nearby was asked, and nobody accepted. ' : 'The package is on its way back to the pharmacy. '}
                <Link to={`/admin/deliveries?tab=${data.request.status === 'paid' ? 'waiting' : 'active'}`} className="font-semibold underline">
                  Open deliveries
                </Link>
              </Notice>
            ) : null}
            {data.request.cancellationReason ? <p>Reason for cancelling: {asSentence(data.request.cancellationReason)}</p> : null}
            {data.canRelease || data.canCancel ? (
              <div className="flex flex-wrap gap-3">
                {data.canRelease ? (
                  <Button look="secondary" onClick={() => setOpen('release')}>
                    Take it from the pharmacy
                  </Button>
                ) : null}
                {data.canCancel ? (
                  <Button look="danger" onClick={() => setOpen('cancel')}>
                    Cancel the order
                  </Button>
                ) : null}
              </div>
            ) : null}
            <Facts order={data} />
            <Details order={data} />
          </>
        )}
      </QueryState>
      {dialog ? (
        <ReasonDialog
          title={dialog.title}
          message={dialog.message}
          label="Reason, which both sides read"
          confirmLabel={dialog.confirmLabel}
          onConfirm={async (reason) => {
            await dialog.run(requestId, reason);
            await queryClient.invalidateQueries({ queryKey: ['admin'] });
            toast(dialog.done);
          }}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </>
  );
}
